"use client";

import * as React from "react";
import { Flag } from "lucide-react";
import {
  formatSurveyAnswer, isSurveyAnswerEmpty,
  type SurveyAnswerValue, type SurveyWorkflowQuestion,
} from "@repo/contracts/survey-question-types";
import { useI18n } from "@/lib/i18n/provider";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DialogTitle, DialogDescription, DialogContent } from "@/components/ui/dialog";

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
  const { t } = useI18n();
  const [open, setOpen] = React.useState(false);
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
    <Dialog open={open} onOpenChange={setOpen}>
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
        <ol className="min-h-0 divide-y divide-border overflow-y-auto">
          {questions.map((q, i) => (
            <li key={q.id}>
              <button type="button" className="flex w-full flex-col gap-1 rounded-control p-3 text-left text-13 transition-colors hover:bg-muted focus-visible:ring-inset"
                onClick={() => { target.current = q; setOpen(false); }}>
                <span className="flex w-full flex-wrap items-center gap-2">
                  <span className="font-medium">{t("survey.public.reviewNumber", { number: i + 1 })}</span>
                  {marked.has(q.id) && <span className="inline-flex items-center gap-1 text-12"><Flag size={12} aria-hidden />{t("survey.public.marked")}</span>}
                  {!completed.has(q.id) && (q.required || !isSurveyAnswerEmpty(answers[q.id])) && (
                    <span className="text-12 text-warning">{t("survey.public.needsCheck")}</span>
                  )}
                </span>
                <span className="w-full break-words">{q.title}</span>
                <span className="w-full whitespace-pre-wrap break-words text-muted-foreground">{display(q)}</span>
              </button>
            </li>
          ))}
        </ol>
      </DialogContent>
    </Dialog>
  );
}
