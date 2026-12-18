"use client";

import * as React from "react";
import Link from "next/link";
import { Scale, Sparkles, Send } from "lucide-react";
import { organizationClaimHref } from "@/lib/brain-view";
import { OrganizationDecisionReference } from "./organization-decision-reference";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useI18n } from "@/lib/i18n/provider";

interface DecisionTemplate {
  readonly id: string;
  readonly labelZh: string;
  readonly labelEn: string;
  readonly questionZh: string;
  readonly questionEn: string;
  readonly optionsZh: string;
  readonly optionsEn: string;
  readonly criteriaZh: string;
  readonly criteriaEn: string;
}

const DECISION_TEMPLATES: readonly DecisionTemplate[] = [
  {
    id: "tech-product",
    labelZh: "产品/技术选型",
    labelEn: "Product / Tech Choice",
    questionZh: "下个季度我们应该优先投入企业私有化部署，还是先打磨公有云 SaaS 增长？",
    questionEn: "Should we prioritize enterprise on-prem deployment or public SaaS growth next quarter?",
    optionsZh: "方案 A：优先企业私有化大单；方案 B：优先 SaaS 自助转化；方案 C：80% SaaS + 20% 标杆私有化",
    optionsEn: "Option A: Enterprise on-prem; Option B: Self-serve SaaS; Option C: 80% SaaS + 20% flagship on-prem",
    criteriaZh: "研发团队 6 人、3 个月内需要见到现金流回款，不能拖垮核心产品迭代速度",
    criteriaEn: "6 engineers, need measurable revenue within 3 months without stalling core product velocity",
  },
  {
    id: "priority",
    labelZh: "优先级排序",
    labelEn: "Prioritization",
    questionZh: "手头有 3 个高价值需求，在资源有限的情况下应该先做哪一个？",
    questionEn: "We have 3 high-value initiatives with limited capacity—which should we execute first?",
    optionsZh: "1. 提升核心留存体验；2. 上线新付费模块；3. 重构底层性能与稳定性",
    optionsEn: "1. Improve core retention UX; 2. Launch new paid module; 3. Refactor core performance & stability",
    criteriaZh: "2 周内必须交付可见成果，尽量降低返工风险",
    criteriaEn: "Deliver visible impact within 2 weeks while minimizing rework risk",
  },
  {
    id: "build-vs-buy",
    labelZh: "自研 vs 采购",
    labelEn: "Build vs. Buy",
    questionZh: "这项能力应该团队自研，还是直接采购成熟第三方方案？",
    questionEn: "Should we build this capability in-house or buy an existing third-party solution?",
    optionsZh: "方案 A：自研（掌控力强、周期长）；方案 B：采购外部服务（上线快、长期订阅成本）",
    optionsEn: "Option A: Build in-house (full control, slower); Option B: Buy SaaS/API (fast launch, recurring cost)",
    criteriaZh: "数据安全合规要求高，年度预算控制在合理范围，1 个月内需上线",
    criteriaEn: "Strict data privacy compliance, bounded annual budget, launch within 1 month",
  },
  {
    id: "strategy",
    labelZh: "战略与商业判断",
    labelEn: "Strategy & Go/No-Go",
    questionZh: "是否应该现在进入这个细分行业市场？",
    questionEn: "Should we enter this vertical market right now?",
    optionsZh: "方案 A：立刻切入做标杆客户；方案 B：先用轻量化 MVP 验证 30 天；方案 C：暂缓观察",
    optionsEn: "Option A: Enter now with flagship clients; Option B: Run a 30-day MVP test; Option C: Defer",
    criteriaZh: "希望先用最小试错成本验证真实付费意愿，保留随时可撤回的退路",
    criteriaEn: "Validate real willingness to pay at minimal cost with a reversible exit path",
  },
];

export function PersonalDecisionDraft({
  disabled, inputDraft, onDraft, onSend, focusComposer,
}: {
  disabled: boolean;
  inputDraft: string;
  onDraft: (draft: string) => void;
  onSend?: (draft: string) => void;
  focusComposer: () => void;
}) {
  const { t, locale } = useI18n();
  const isEn = locale === "en";
  const [open, setOpen] = React.useState(false);
  const [question, setQuestion] = React.useState("");
  const [options, setOptions] = React.useState("");
  const [criteria, setCriteria] = React.useState("");
  const reference = React.useContext(OrganizationDecisionReference);
  const shared = reference?.result.status === "ready" ? reference.result : null;
  const returnToComposer = React.useRef(false);

  const buildStructuredDraft = () =>
    [
      t("chatDecision.questionDraft", { value: question.trim() }),
      options.trim() ? t("chatDecision.optionsDraft", { value: options.trim() }) : "",
      criteria.trim() ? t("chatDecision.criteriaDraft", { value: criteria.trim() }) : "",
      t("chatDecision.evidence"),
      t("chatDecision.answer"),
      inputDraft.trim() ? t("chatDecision.existingDraft", { value: inputDraft }) : "",
    ]
      .filter(Boolean)
      .join("\n\n");

  const resetAndClose = (shouldFocusComposer: boolean) => {
    setQuestion("");
    setOptions("");
    setCriteria("");
    returnToComposer.current = shouldFocusComposer;
    setOpen(false);
  };

  const handleUseDraft = () => {
    if (!question.trim() || disabled) return;
    onDraft(buildStructuredDraft());
    resetAndClose(true);
  };

  const handleSendDirect = () => {
    if (!question.trim() || disabled) return;
    const draft = buildStructuredDraft();
    if (onSend) {
      onSend(draft);
      resetAndClose(false);
    } else {
      onDraft(draft);
      resetAndClose(true);
    }
  };

  const applyTemplate = (tpl: DecisionTemplate) => {
    setQuestion(isEn ? tpl.questionEn : tpl.questionZh);
    setOptions(isEn ? tpl.optionsEn : tpl.optionsZh);
    setCriteria(isEn ? tpl.criteriaEn : tpl.criteriaZh);
  };

  return (
    <div className="space-y-1">
      {reference?.result.status === "loading" ? <p role="status" className="text-12">{t("chatDecision.referenceLoading")}</p> : null}
      {reference?.result.status === "unavailable" ? <p role="status" className="text-12">{t("chatDecision.referenceUnavailable")}</p> : null}
      {reference?.result.status === "failed" ? (
        <div className="flex flex-wrap items-center gap-2">
          <p role="alert" className="text-12">{t("chatDecision.referenceFailed")}</p>
          <Button size="xs" variant="outline" onClick={reference.retry}>{t("ui.retry")}</Button>
        </div>
      ) : null}
      {shared ? (
        <p className="text-12 text-muted-foreground">
          {t("chatDecision.referenceReady")} <Link href={organizationClaimHref(shared.id)} className="underline">{t("brain.review.open")}</Link>
        </p>
      ) : null}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogTrigger asChild>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            disabled={disabled}
            data-testid="chat-decision-trigger"
            className="gap-1.5 text-muted-foreground transition-colors duration-fast hover:text-foreground"
          >
            <Scale aria-hidden className="h-3.5 w-3.5" />
            <span>{t("chatDecision.start")}</span>
          </Button>
        </DialogTrigger>
        <DialogContent
          className="max-w-lg overflow-y-auto"
          data-testid="chat-decision-dialog"
          onCloseAutoFocus={(event) => {
            if (!returnToComposer.current) return;
            event.preventDefault();
            returnToComposer.current = false;
            focusComposer();
          }}
        >
          <div className="space-y-1">
            <DialogTitle className="flex items-center gap-2 text-16 font-semibold">
              <Scale aria-hidden className="h-4 w-4 text-primary" />
              <span>{t("chatDecision.start")}</span>
            </DialogTitle>
            <DialogDescription className="text-12 text-muted-foreground">
              {isEn
                ? "Pick a quick scenario or type your question. AI will output a structured comparison matrix, risk audit, and a reversible next step."
                : "点选下方常见场景一键填入，或直接写下你的问题。AI 将输出：方案对比矩阵 · 成本与风险评估 · 可逆的下一步行动。"}
            </DialogDescription>
          </div>

          <div className="space-y-1.5">
            <p className="text-11 font-medium text-muted-foreground">
              {isEn ? "Quick scenarios (click to pre-fill)" : "常见决策场景（点击一键示例填入）"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {DECISION_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  data-testid={`decision-template-${tpl.id}`}
                  onClick={() => applyTemplate(tpl)}
                  className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2.5 py-1 text-11 font-medium text-foreground transition-colors duration-fast hover:border-primary/40 hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Sparkles aria-hidden className="h-3 w-3 text-primary" />
                  <span>{isEn ? tpl.labelEn : tpl.labelZh}</span>
                </button>
              ))}
            </div>
          </div>

          {shared ? (
            <div className="space-y-2 rounded-card border border-border bg-muted/30 p-3 text-13">
              <p className="break-words">{shared.statement}</p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={Boolean(question.trim()) || disabled}
                onClick={() => setQuestion(t("chatDecision.referenceQuestion", { statement: shared.statement.slice(0, 480) }))}
              >
                {t("chatDecision.referenceUse")}
              </Button>
            </div>
          ) : null}

          <form
            className="space-y-3"
            onSubmit={(event) => {
              event.preventDefault();
              handleSendDirect();
            }}
          >
            <label className="block space-y-1 text-13 font-medium text-foreground">
              <span>{t("chatDecision.question")}</span>
              <textarea
                required
                rows={2}
                maxLength={600}
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder={
                  isEn
                    ? "e.g., Should we launch enterprise on-prem first or focus on SaaS self-serve?"
                    : "例如：下季度我们应该优先做企业私有化部署，还是先推 SaaS 团队版？"
                }
                className="block w-full rounded-control border border-border bg-background p-2.5 text-13 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <label className="block space-y-1 text-13 font-medium text-foreground">
              <span>{t("chatDecision.options")}</span>
              <textarea
                rows={2}
                maxLength={600}
                value={options}
                onChange={(event) => setOptions(event.target.value)}
                placeholder={
                  isEn
                    ? "e.g., Option A: ... ; Option B: ... (leave blank if you want AI to propose options)"
                    : "例如：方案 A：…；方案 B：…（留空也可由 AI 帮你发散备选方案）"
                }
                className="block w-full rounded-control border border-border bg-background p-2.5 text-13 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <label className="block space-y-1 text-13 font-medium text-foreground">
              <span>{t("chatDecision.criteria")}</span>
              <textarea
                rows={2}
                maxLength={600}
                value={criteria}
                onChange={(event) => setCriteria(event.target.value)}
                placeholder={
                  isEn
                    ? "e.g., Budget cap, deadline, team size, or non-negotiable red lines"
                    : "例如：预算上限、时间节点、团队人力或不能触碰的红线约束"
                }
                className="block w-full rounded-control border border-border bg-background p-2.5 text-13 font-normal text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </label>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                disabled={!question.trim() || disabled}
                data-testid="chat-decision-use-draft"
                onClick={handleUseDraft}
              >
                {t("chatDecision.useDraft")}
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={!question.trim() || disabled}
                data-testid="chat-decision-send-now"
                className="gap-1.5"
              >
                <Send aria-hidden className="h-3.5 w-3.5" />
                <span>{isEn ? "Analyze & Decide" : "开始决策分析"}</span>
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
