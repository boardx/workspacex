"use client";

import * as React from "react";
import { Link2, ClipboardCheck, BrainCircuit } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n/provider";
import { SURVEY_CONCLUSIONS, SURVEY_QUESTIONS, MIN_INFERABLE_N } from "@/lib/mock/survey";
import { distillModuleInsightsToBrain } from "@/lib/kg-cross-module-distill";

/**
 * 问卷 · 右栏：结果进证据链（UC-12.3 AC1：问卷结论能点回原始分布）。
 * 每条结论都挂题目锚点；样本量 < 8 的结论显式标「不可推断」且禁止直接沉淀进知识图谱。
 */
export function SurveyEvidence() {
  const { locale } = useI18n();
  const isZh = locale === "zh-CN";
  const [savedIds, setSavedIds] = React.useState<Record<string, boolean>>({});
  const [savingId, setSavingId] = React.useState<string | null>(null);

  return (
    <div className="flex flex-col gap-3 p-3" data-testid="survey-evidence">
      <div className="flex items-center gap-1.5">
        <ClipboardCheck aria-hidden className="h-3.5 w-3.5 text-primary" />
        <h2 className="text-13 font-semibold">{isZh ? "结果进证据链" : "Evidence Chain"}</h2>
      </div>
      <p className="text-10 text-muted-foreground">
        {isZh
          ? "问卷结论进入证据链后同样要可定位——每条都能点回它所依据的原始分布。无锚点或样本不足不入库。"
          : "Every survey conclusion traces back to its raw question distribution. Unanchored or low-sample items cannot enter the Knowledge Brain."}
      </p>
      <ul className="flex flex-col gap-2">
        {SURVEY_CONCLUSIONS.map((c) => {
          const q = SURVEY_QUESTIONS.find((x) => x.id === c.questionId);
          const inferable = c.sampleN >= MIN_INFERABLE_N;
          const isSaved = Boolean(savedIds[c.id]);
          return (
            <li key={c.id} data-testid={`survey-conclusion-${c.id}`} className="flex flex-col gap-1.5 rounded-md border border-border-subtle bg-card p-2">
              <div className="flex flex-wrap items-center gap-1">
                {c.machine && <Badge tone="ai">{isZh ? "AI 候选" : "AI Candidate"}</Badge>}
                {c.confirmed || isSaved
                  ? <Badge tone="primary">{isZh ? "已入库" : "In Brain"}</Badge>
                  : <Badge tone="neutral">{isZh ? "待确认" : "Pending"}</Badge>}
                {!inferable && <Badge tone="warning">{isZh ? `n=${c.sampleN} · 不可推断` : `n=${c.sampleN} · Low Sample`}</Badge>}
              </div>
              <p className="text-11 leading-snug">{c.text}</p>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <a
                  href={`#survey-q-${c.questionId}`}
                  data-testid={`survey-conclusion-anchor-${c.id}`}
                  className="inline-flex items-center gap-1 self-start rounded-sm px-1 py-0.5 text-10 text-primary transition-colors duration-200 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Link2 aria-hidden className="h-3 w-3" />
                  {isZh
                    ? `点回原始分布 · ${q ? `Q${q.no}` : "题目"}（n=${c.sampleN}）`
                    : `Jump to distribution · ${q ? `Q${q.no}` : "Q"} (n=${c.sampleN})`}
                </a>
                {inferable && (
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    data-testid={`survey-conclusion-distill-${c.id}`}
                    disabled={savingId === c.id || isSaved}
                    onClick={() => {
                      setSavingId(c.id);
                      void distillModuleInsightsToBrain({
                        sourceKind: "survey",
                        sourceRef: `survey-${c.id}`,
                        sourceTitle: q ? `Survey Q${q.no}` : "Survey Insight",
                        text: c.text,
                      })
                        .then((res) => {
                          if (res.ok) setSavedIds((prev) => ({ ...prev, [c.id]: true }));
                        })
                        .finally(() => setSavingId(null));
                    }}
                  >
                    <BrainCircuit aria-hidden className="mr-1 h-3 w-3" />
                    {isSaved
                      ? (isZh ? "已入脑" : "Saved")
                      : savingId === c.id
                        ? (isZh ? "入库中…" : "Saving…")
                        : (isZh ? "入库知识大脑" : "Save to Brain")}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
