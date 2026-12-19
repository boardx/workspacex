"use client";

import * as React from "react";
import { Flag } from "lucide-react";
import {
  formatSurveyAnswer, isSurveyAnswerEmpty, validateSurveyAnswer,
  type SurveyAnswerValue, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey-question-types";
import { useI18n } from "@/lib/i18n/provider";
import { displaySurveyAnswerMessage } from "@/lib/survey/display-answer-message";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogTitle, DialogDescription, DialogContent } from "@/components/ui/dialog";

const normalize = (text: string) => text.normalize("NFKC").trim().toLocaleLowerCase();

/** The recap is local. Only visible questions enter the DOM and uploaded IDs stay private. */
export function AnswerReview({ questions, answers, completed, marked, names, onNavigate, disabled }: {
  questions: SurveyWorkflowQuestion[];
  answers: Record<string, SurveyAnswerValue>;
  completed: ReadonlySet<string>;
  marked: ReadonlySet<string>;
  names: Record<string, string>;
  onNavigate: (question: SurveyWorkflowQuestion) => void;
  disabled: boolean;
}) {
  const { t, locale } = useI18n();
  const en = locale === "en";
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<"all" | "marked" | "pending">("all");
  const allFilter = React.useRef<HTMLButtonElement>(null);
  const search = React.useRef<HTMLInputElement>(null);
  const countId = React.useId();
  function resetFilters() {
    setQuery("");
    setFilter("all");
  }
  const term = normalize(query);
  const keywords = term.split(/\s+/).map(word => {
    const number = /^q(\d+)$/.exec(word);
    return number ? Number(number[1]) : word;
  });
  const matches = open ? questions.flatMap((q, i) => {
    const title = normalize(q.title);
    if (!keywords.every(word => typeof word === "number" ? i + 1 === word : title.includes(word))) return [];
    const empty = isSurveyAnswerEmpty(answers[q.id]);
    const pending = !completed.has(q.id) && (q.required || !empty);
    return [{ q, i, pending, empty, flagged: marked.has(q.id) }];
  }) : [];
  const counts = {
    all: matches.length,
    marked: matches.filter(item => item.flagged).length,
    pending: matches.filter(item => item.pending).length,
  };
  const results = matches.filter(item => filter === "all" || (filter === "marked" ? item.flagged : item.pending));
  const noResults = term || filter === "all" ? t("survey.public.noQuestion")
    : filter === "pending" ? (en ? "No answers need attention." : "没有待检查的题目")
    : (en ? "No questions flagged yet." : "还没有标记题目");
  const target = React.useRef<SurveyWorkflowQuestion>();
  const count = questions.filter(q => marked.has(q.id)).length;
  function display(q: SurveyWorkflowQuestion) {
    const value = answers[q.id];
    if (value === undefined || isSurveyAnswerEmpty(value)) return t("survey.public.unanswered");
    if (q.type === "file" || q.type === "signature") {
      return Array.isArray(value) ? value.map(id => names[id] ?? t("survey.public.uploaded")).join(", ") : "";
    }
    return formatSurveyAnswer(q, value);
  }
  return (
    <Dialog open={open} onOpenChange={next => {
      if (next) resetFilters();
      setOpen(next);
    }}>
      <DialogTrigger asChild>
        <Button type="button" variant="ghost" size="sm" disabled={disabled}>
          {count ? t("survey.public.reviewMarked", { count }) : t("survey.public.review")}
        </Button>
      </DialogTrigger>
      <DialogContent className="max-w-xl" onCloseAutoFocus={event => {
        if (target.current) {
          event.preventDefault();
          onNavigate(target.current);
          target.current = undefined;
        }
      }}>
        <DialogTitle>{t("survey.public.review")}</DialogTitle>
        <DialogDescription>{t("survey.public.reviewHelp")}</DialogDescription>
        <div className="space-y-2">
          <Input ref={search} type="search" autoComplete="off" aria-label={t("survey.public.findTitle")}
            placeholder={en ? "Question number (Q2) or title keywords" : "搜索题号（如 Q2）或题目关键词"}
            value={query} onChange={e => setQuery(e.target.value)} />
          <div className="flex flex-wrap gap-1">
            {(["all", "marked", "pending"] as const).map(key => (
              <Button key={key} type="button" size="sm" className="px-2" variant={filter === key ? "secondary" : "ghost"}
                ref={key === "all" ? allFilter : undefined}
                aria-describedby={`${countId}-${key}`}
                aria-pressed={filter === key} onClick={() => setFilter(key)}>
                {t(key === "all" ? "survey.public.reviewAll" : key === "marked" ? "survey.public.reviewFlags" : "survey.public.reviewPending")}
                <span id={`${countId}-${key}`} aria-hidden="true" className="tabular-nums">{counts[key]}</span>
              </Button>
            ))}
          </div>
        </div>
        {!results.length && (
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2">
            <p role="status" className="text-13 text-muted-foreground">{noResults}</p>
            {term && (
              <Button type="button" variant="outline" onClick={() => {
                setQuery("");
                search.current?.focus();
              }}>{t("survey.public.clearSearch")}</Button>
            )}
            {questions.length > 0 && filter !== "all" && (
              <Button type="button" variant={term ? "ghost" : "outline"} onClick={() => {
                resetFilters();
                allFilter.current?.focus();
              }}>
                {t("survey.public.showAllQuestions")}
              </Button>
            )}
          </div>
        )}
        <ol hidden={!results.length} className="min-h-0 divide-y divide-border overflow-y-auto">
          {results.map(({ q, i, pending, empty, flagged }) => {
            const issue = pending ? validateSurveyAnswer(q, answers[q.id])[0] : undefined;
            return (
              <li key={q.id}>
                <button type="button" className="flex w-full flex-col gap-1 rounded-control p-3 text-left text-13 transition-colors hover:bg-muted focus-visible:ring-inset"
                  onClick={() => { target.current = q; setOpen(false); }}>
                  <span className="flex w-full flex-wrap items-center gap-2">
                    <span className="font-medium">{t("survey.public.reviewNumber", { number: i + 1 })}</span>
                    {flagged && <span className="inline-flex items-center gap-1 text-12"><Flag size={12} aria-hidden />{t("survey.public.marked")}</span>}
                    {pending && (
                      <span className="text-12 text-warning">
                        {empty ? (en ? "Required answer missing" : "必答未填") : (en ? "Invalid answer" : "答案有误")}
                      </span>
                    )}
                  </span>
                  <span className="w-full break-words">{q.title}</span>
                  {(!empty || !issue) && <span className="w-full whitespace-pre-wrap break-words text-muted-foreground">{display(q)}</span>}
                  {issue && <span className="w-full break-words text-12 text-destructive">{displaySurveyAnswerMessage(q, issue, t)}</span>}
                </button>
              </li>
            );
          })}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
